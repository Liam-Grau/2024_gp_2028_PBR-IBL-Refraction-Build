#version 460 core

layout (location = 0) in vec3 aPos;
layout (location = 1) in vec4 aColor;
layout (location = 2) in vec3 aNorm;
layout (location = 3) in vec2 aUV;

out vec3 vertexUV;

uniform mat3 V;
uniform mat4 P;

void main()
{
	vertexUV = aPos;
	vec4 pos = P * mat4(V) * vec4(aPos, 1.0);
	gl_Position = pos.xyww;
}
